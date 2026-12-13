import React from "react";
import {recordPerformance} from "~/lib/bm/performance";
export class OptionalHostBoundary extends React.Component<{children:React.ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 componentDidCatch(){recordPerformance("recovery:optional-host-error",1);}
 render(){return this.state.failed?null:this.props.children;}
}
